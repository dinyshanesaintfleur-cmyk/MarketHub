import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertProductionConfig } from '../server/production-config.js';
import { assertPostgresRuntimeRole, assertPostgresSchema, REQUIRED_POSTGRES_TABLES } from '../server/postgres-schema.js';
import { loadSecretFiles } from '../server/secrets.js';

const projectRef = 'abcdefghijklmnopqrst';
const otherProjectRef = 'zzzzzzzzzzzzzzzzzzzz';
const databaseUrl = `postgresql://postgres.${projectRef}:fake@aws-1-us-west-2.pooler.supabase.com:5432/postgres`;
const validEnv = {
  RINIVO_RUNTIME_DATABASE_URL: databaseUrl,
  RINIVO_SUPABASE_PROJECT_REF: projectRef,
  APP_ORIGINS: 'https://rinivo.example,capacitor://localhost,https://localhost',
  PUBLIC_APP_URL: 'https://rinivo.example',
  TRUST_PROXY: '1',
  HOST: '0.0.0.0',
  RESEND_API_KEY: 'test-only',
  RESEND_FROM_EMAIL: 'Rinivo <no-reply@example.com>',
};
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secretTestDir = mkdtempSync(path.join(os.tmpdir(), 'rinivo-secrets-'));
const runtimeSecretFile = path.join(secretTestDir, 'runtime-db-url');
const emptySecretFile = path.join(secretTestDir, 'empty');
writeFileSync(runtimeSecretFile, `${databaseUrl}\n`, { mode: 0o600 });
writeFileSync(emptySecretFile, '', { mode: 0o600 });

const cases = [
  ['loads runtime database credential from a protected file', () => {
    const env = { RINIVO_RUNTIME_DATABASE_URL_FILE: runtimeSecretFile };
    loadSecretFiles(env);
    assert.equal(env.RINIVO_RUNTIME_DATABASE_URL, databaseUrl);
  }],
  ['rejects an empty secret file without displaying its contents', () => {
    assert.throws(() => loadSecretFiles({ MESSAGE_ENCRYPTION_KEY_FILE: emptySecretFile }), /MESSAGE_ENCRYPTION_KEY_FILE is empty/);
  }],
  ['rejects conflicting inline and file credentials', () => {
    assert.throws(() => loadSecretFiles({ RINIVO_RUNTIME_DATABASE_URL: 'inline-secret', RINIVO_RUNTIME_DATABASE_URL_FILE: runtimeSecretFile }), /Conflicting values/);
  }],
  ['accepts complete production configuration', () => assert.equal(assertProductionConfig(validEnv, databaseUrl).projectRef, projectRef)],
  ['requires a valid explicit 20-character Supabase project reference', () => assert.throws(() => assertProductionConfig({ ...validEnv, RINIVO_SUPABASE_PROJECT_REF: '' }, databaseUrl), /20-character/)],
  ['rejects missing database connection', () => assert.throws(() => assertProductionConfig(validEnv, ''), /DATABASE_URL/)],
  ['requires a dedicated runtime database credential', () => assert.throws(() => assertProductionConfig({ ...validEnv, RINIVO_RUNTIME_DATABASE_URL: '' }, databaseUrl), /RINIVO_RUNTIME_DATABASE_URL/)],
  ['rejects a different Supabase project', () => assert.throws(() => assertProductionConfig({ ...validEnv, RINIVO_RUNTIME_DATABASE_URL: databaseUrl.replace(projectRef, otherProjectRef) }, databaseUrl.replace(projectRef, otherProjectRef)), /expected/)],
  ['rejects non-HTTPS web origins', () => assert.throws(() => assertProductionConfig({ ...validEnv, APP_ORIGINS: 'http://rinivo.example,capacitor://localhost' }, databaseUrl), /HTTPS/)],
  ['requires the native app origin', () => assert.throws(() => assertProductionConfig({ ...validEnv, APP_ORIGINS: 'https://rinivo.example' }, databaseUrl), /capacitor/)],
  ['requires the Android WebView HTTPS origin', () => assert.throws(() => assertProductionConfig({ ...validEnv, APP_ORIGINS: 'https://rinivo.example,capacitor://localhost' }, databaseUrl), /https:\/\/localhost/)],
  ['requires the HTTPS proxy trust setting', () => assert.throws(() => assertProductionConfig({ ...validEnv, TRUST_PROXY: '' }, databaseUrl), /TRUST_PROXY=1/)],
  ['rejects invalid public service ports', () => assert.throws(() => assertProductionConfig(validEnv, databaseUrl, 70000), /PORT/)],
  ['rejects an invalid non-HTTPS public app URL', () => assert.throws(() => assertProductionConfig({ ...validEnv, PUBLIC_APP_URL: 'http://rinivo.example' }, databaseUrl), /HTTPS/)],
  ['accepts the HTTPS public URL as its own exact trusted origin', () => assert.equal(assertProductionConfig({ ...validEnv, APP_ORIGINS: 'capacitor://localhost,https://localhost' }, databaseUrl).publicOrigin, 'https://rinivo.example')],
  ['requires production password-recovery email settings', () => assert.throws(() => assertProductionConfig({ ...validEnv, RESEND_API_KEY: '' }, databaseUrl), /RESEND_API_KEY/)],
  ['accepts the full Rinivo database schema before startup', async () => {
    const db = { prepare: (sql) => sql.includes('information_schema.columns')
      ? { all: async () => [{ column_name: 'last_seen_at' }, { column_name: 'theme' }] }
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
      ? { all: async () => [{ column_name: 'theme' }] }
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
        RINIVO_RUNTIME_DATABASE_URL: databaseUrl,
        RINIVO_SUPABASE_PROJECT_REF: projectRef,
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
        RINIVO_RUNTIME_DATABASE_URL: databaseUrl.replace(projectRef, otherProjectRef),
        RINIVO_SUPABASE_PROJECT_REF: projectRef,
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
    assert.match(child.stderr, new RegExp(`points to Supabase project ${otherProjectRef}`));
    assert.doesNotMatch(child.stderr, /ECONNREFUSED|ENOTFOUND|password authentication failed/i);
  }],
];

try {
  for (const [name, run] of cases) {
    await run();
    process.stdout.write(`PASS ${name}\n`);
  }
} finally {
  rmSync(secretTestDir, { recursive: true, force: true });
}
process.stdout.write(`${cases.length}/${cases.length} production configuration checks passed.\n`);
