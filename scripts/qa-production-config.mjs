import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertProductionConfig, MARKETHUB_SUPABASE_PROJECT_REF } from '../server/production-config.js';
import { assertPostgresRuntimeRole, assertPostgresSchema, REQUIRED_POSTGRES_TABLES } from '../server/postgres-schema.js';

const databaseUrl = `postgresql://postgres.${MARKETHUB_SUPABASE_PROJECT_REF}:fake@aws-1-us-west-2.pooler.supabase.com:5432/postgres`;
const validEnv = {
  MARKETHUB_RUNTIME_DATABASE_URL: databaseUrl,
  MARKETHUB_SUPABASE_PROJECT_REF,
  APP_ORIGINS: 'https://markethub.example,capacitor://localhost',
  PUBLIC_APP_URL: 'https://markethub.example',
  TRUST_PROXY: '1',
  HOST: '0.0.0.0',
  RESEND_API_KEY: 'test-only',
  RESEND_FROM_EMAIL: 'Markethub <no-reply@example.com>',
};
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const cases = [
  ['accepts complete production configuration', () => assert.equal(assertProductionConfig(validEnv, databaseUrl).projectRef, MARKETHUB_SUPABASE_PROJECT_REF)],
  ['rejects missing database connection', () => assert.throws(() => assertProductionConfig(validEnv, ''), /DATABASE_URL/)],
  ['requires a dedicated runtime database credential', () => assert.throws(() => assertProductionConfig({ ...validEnv, MARKETHUB_RUNTIME_DATABASE_URL: '' }, databaseUrl), /MARKETHUB_RUNTIME_DATABASE_URL/)],
  ['rejects a different Supabase project', () => assert.throws(() => assertProductionConfig({ ...validEnv, MARKETHUB_RUNTIME_DATABASE_URL: databaseUrl.replace(MARKETHUB_SUPABASE_PROJECT_REF, 'oxjahmswflurmkzfqyfl') }, databaseUrl.replace(MARKETHUB_SUPABASE_PROJECT_REF, 'oxjahmswflurmkzfqyfl')), /expected|must equal/)],
  ['rejects non-HTTPS web origins', () => assert.throws(() => assertProductionConfig({ ...validEnv, APP_ORIGINS: 'http://markethub.example,capacitor://localhost' }, databaseUrl), /HTTPS/)],
  ['requires the native app origin', () => assert.throws(() => assertProductionConfig({ ...validEnv, APP_ORIGINS: 'https://markethub.example' }, databaseUrl), /capacitor/)],
  ['requires the HTTPS proxy trust setting', () => assert.throws(() => assertProductionConfig({ ...validEnv, TRUST_PROXY: '' }, databaseUrl), /TRUST_PROXY=1/)],
  ['rejects invalid public service ports', () => assert.throws(() => assertProductionConfig(validEnv, databaseUrl, 70000), /PORT/)],
  ['rejects an invalid non-HTTPS public app URL', () => assert.throws(() => assertProductionConfig({ ...validEnv, PUBLIC_APP_URL: 'http://markethub.example' }, databaseUrl), /HTTPS/)],
  ['accepts the HTTPS public URL as its own exact trusted origin', () => assert.equal(assertProductionConfig({ ...validEnv, APP_ORIGINS: 'capacitor://localhost' }, databaseUrl).publicOrigin, 'https://markethub.example')],
  ['requires production password-recovery email settings', () => assert.throws(() => assertProductionConfig({ ...validEnv, RESEND_API_KEY: '' }, databaseUrl), /RESEND_API_KEY/)],
  ['accepts the full MarketHub database schema before startup', async () => {
    const db = { prepare: (sql) => sql.includes('information_schema.columns')
      ? { get: async () => ({ present: 1 }) }
      : { all: async () => REQUIRED_POSTGRES_TABLES.map((table_name) => ({ table_name })) } };
    assert.equal(await assertPostgresSchema(db), true);
  }],
  ['accepts a restricted PostgreSQL runtime role', async () => {
    const db = { prepare: () => ({ get: async () => ({ is_superuser: false, bypasses_rls: false, can_create_roles: false }) }) };
    assert.equal(await assertPostgresRuntimeRole(db), true);
  }],
  ['rejects a PostgreSQL runtime role that bypasses RLS', async () => {
    const db = { prepare: () => ({ get: async () => ({ is_superuser: false, bypasses_rls: true, can_create_roles: false }) }) };
    await assert.rejects(assertPostgresRuntimeRole(db), /too privileged/);
  }],
  ['rejects an incomplete database schema before startup', async () => {
    const db = { prepare: () => ({ all: async () => [{ table_name: 'users' }] }) };
    await assert.rejects(assertPostgresSchema(db), /schema is incomplete.*sessions/);
  }],
  ['rejects a database schema missing the online-presence column', async () => {
    const db = { prepare: (sql) => sql.includes('information_schema.columns')
      ? { get: async () => null }
      : { all: async () => REQUIRED_POSTGRES_TABLES.map((table_name) => ({ table_name })) } };
    await assert.rejects(assertPostgresSchema(db), /missing public\.users\.last_seen_at/);
  }],
  ['production server fails before connecting if recovery email is not configured', () => {
    const child = spawnSync(process.execPath, ['server/index.js'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATABASE_URL: databaseUrl,
        MARKETHUB_RUNTIME_DATABASE_URL: databaseUrl,
        MARKETHUB_SUPABASE_PROJECT_REF,
        MESSAGE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        APP_ORIGINS: validEnv.APP_ORIGINS,
        PUBLIC_APP_URL: validEnv.PUBLIC_APP_URL,
        HOST: validEnv.HOST,
        TRUST_PROXY: validEnv.TRUST_PROXY,
        RESEND_API_KEY: '',
        RESEND_FROM_EMAIL: '',
      },
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /RESEND_API_KEY and RESEND_FROM_EMAIL are required/);
    assert.doesNotMatch(child.stderr, /ECONNREFUSED|ENOTFOUND|password authentication failed/i);
  }],
  ['production server rejects the wrong Supabase project before connecting', () => {
    const child = spawnSync(process.execPath, ['server/index.js'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATABASE_URL: databaseUrl,
        MARKETHUB_RUNTIME_DATABASE_URL: databaseUrl.replace(MARKETHUB_SUPABASE_PROJECT_REF, 'oxjahmswflurmkzfqyfl'),
        MARKETHUB_SUPABASE_PROJECT_REF,
        MESSAGE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        APP_ORIGINS: validEnv.APP_ORIGINS,
        PUBLIC_APP_URL: validEnv.PUBLIC_APP_URL,
        HOST: validEnv.HOST,
        TRUST_PROXY: validEnv.TRUST_PROXY,
        RESEND_API_KEY: 'test-only',
        RESEND_FROM_EMAIL: validEnv.RESEND_FROM_EMAIL,
      },
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /points to Supabase project oxjahmswflurmkzfqyfl/);
    assert.doesNotMatch(child.stderr, /ECONNREFUSED|ENOTFOUND|password authentication failed/i);
  }],
];

for (const [name, run] of cases) {
  await run();
  process.stdout.write(`PASS ${name}\n`);
}
process.stdout.write(`${cases.length}/${cases.length} production configuration checks passed.\n`);
