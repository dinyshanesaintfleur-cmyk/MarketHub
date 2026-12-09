import 'dotenv/config';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSupabaseProjectRef } from '../server/supabase-project-ref.js';
import { decryptBackupToStream, verifyEncryptedBackup } from './encrypted-backup.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function secret(name) {
  const filePath = process.env[`${name}_FILE`];
  if (filePath) {
    try { return (await readFile(filePath, 'utf8')).replace(/\r?\n$/, ''); }
    catch { throw new Error(`${name}_FILE could not be read.`); }
  }
  return process.env[name] || '';
}

function connectionEnvironment(connectionString) {
  let url;
  try { url = new URL(connectionString); }
  catch { throw new Error('Restore database URI is invalid.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Restore database URI must use PostgreSQL.');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (!url.hostname || !database || !username || !password) throw new Error('Restore database URI is incomplete.');
  const childEnv = {};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LANG', 'LC_ALL', 'TZ']) {
    if (process.env[name] !== undefined) childEnv[name] = process.env[name];
  }
  return {
    ...childEnv,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: username,
    PGPASSWORD: password,
    PGDATABASE: database,
    PGSSLMODE: 'verify-full',
    PGSSLROOTCERT: path.join(root, 'certs', 'supabase-prod-ca-2021.crt'),
    PGCONNECT_TIMEOUT: '10',
    PGAPPNAME: 'rinivo-encrypted-restore',
  };
}

const backupPath = process.argv[2];
const databaseUrl = await secret('RINIVO_RESTORE_DATABASE_URL');
const encryptionKeyText = await secret('RINIVO_BACKUP_ENCRYPTION_KEY');
const targetRef = String(process.env.RINIVO_RESTORE_PROJECT_REF || '').trim().toLowerCase();
const confirmedTargetRef = String(process.env.RINIVO_RESTORE_CONFIRM_PROJECT_REF || '').trim().toLowerCase();
if (!backupPath) throw new Error('Provide the encrypted backup file path.');
if (!databaseUrl) throw new Error('Set RINIVO_RESTORE_DATABASE_URL or RINIVO_RESTORE_DATABASE_URL_FILE in the private environment.');
if (!encryptionKeyText) throw new Error('Set RINIVO_BACKUP_ENCRYPTION_KEY_FILE in the private environment.');
if (!targetRef || targetRef !== confirmedTargetRef) throw new Error('Set RINIVO_RESTORE_CONFIRM_PROJECT_REF to the exact intended restore project reference.');
const key = Buffer.from(encryptionKeyText, 'base64');
if (key.length !== 32) throw new Error('RINIVO_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes.');
assertSupabaseProjectRef(databaseUrl, targetRef);

const archive = await verifyEncryptedBackup(backupPath, key);
if (String(process.env.RINIVO_RESTORE_SOURCE_REF || '').trim().toLowerCase() !== archive.projectRef) {
  throw new Error('Set RINIVO_RESTORE_SOURCE_REF to confirm the source project embedded in this backup.');
}
const dbEnv = connectionEnvironment(databaseUrl);
const dbName = dbEnv.PGDATABASE;
const pgRestore = spawn(process.env.PG_RESTORE_BIN || 'pg_restore', [
  '--data-only', '--no-owner', '--no-acl', '--exit-on-error', '--single-transaction', '--dbname', dbName,
], { env: dbEnv, stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
pgRestore.stderr.on('data', () => {});
const closed = new Promise((resolve) => {
  pgRestore.once('error', (error) => resolve({ error }));
  pgRestore.once('close', (code) => resolve({ code }));
});

try {
  await decryptBackupToStream(backupPath, key, pgRestore.stdin, archive.projectRef);
  const result = await closed;
  if (result.error || result.code !== 0) throw new Error('pg_restore failed.');
  process.stdout.write(`Encrypted backup restored into the confirmed Supabase project ${targetRef}.\n`);
} catch {
  pgRestore.kill();
  await closed;
  process.stderr.write('Restore failed and was rolled back by pg_restore single-transaction mode. Check that migrations were applied to an empty target project.\n');
  process.exitCode = 1;
}
