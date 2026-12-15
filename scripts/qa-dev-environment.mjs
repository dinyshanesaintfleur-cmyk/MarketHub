import assert from 'node:assert/strict';
import { createLocalDevelopmentEnvironment } from './dev-environment.mjs';

const source = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://credential-must-not-leak@example.invalid/db',
  RINIVO_RUNTIME_DATABASE_URL: 'postgresql://runtime-must-not-connect@example.invalid/db',
  RINIVO_RUNTIME_DATABASE_URL_FILE: 'C:/secrets/runtime-url',
  RINIVO_SUPABASE_PROJECT_REF: 'abcdefghijklmnopqrst',
  MARKETHUB_RUNTIME_DATABASE_URL: 'postgresql://legacy-must-not-connect@example.invalid/db',
  MARKETHUB_RUNTIME_DATABASE_URL_FILE: 'C:/secrets/legacy-url',
  DATABASE_PATH: 'C:/temp/rinivo-test.sqlite',
  APP_ORIGINS: 'http://localhost:4175',
};

const local = createLocalDevelopmentEnvironment(source);
assert.equal(local.NODE_ENV, 'development');
assert.equal(local.DATABASE_URL, '');
assert.equal(local.RINIVO_RUNTIME_DATABASE_URL, '');
assert.equal(local.RINIVO_RUNTIME_DATABASE_URL_FILE, '');
assert.equal(local.RINIVO_SUPABASE_PROJECT_REF, '');
assert.equal(local.MARKETHUB_RUNTIME_DATABASE_URL, '');
assert.equal(local.MARKETHUB_RUNTIME_DATABASE_URL_FILE, '');
assert.equal(local.DATABASE_PATH, source.DATABASE_PATH);
assert.equal(local.APP_ORIGINS, source.APP_ORIGINS);
assert.equal(source.RINIVO_RUNTIME_DATABASE_URL.includes('must-not-connect'), true);

console.log('PASS local development clears hosted database credentials and preserves local settings');
