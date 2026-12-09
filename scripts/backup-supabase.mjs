import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';
import { encryptStreamToBackup } from './encrypted-backup.js';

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
  catch { throw new Error('Backup database URI is invalid.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Backup database URI must use PostgreSQL.');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (!url.hostname || !database || !username || !password) throw new Error('Backup database URI is incomplete.');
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
    PGAPPNAME: 'rinivo-encrypted-backup',
  };
}

const databaseUrl = await secret('RINIVO_BACKUP_DATABASE_URL');
const encryptionKeyText = await secret('RINIVO_BACKUP_ENCRYPTION_KEY');
const projectRef = String(process.env.RINIVO_SUPABASE_PROJECT_REF || '').trim().toLowerCase();
if (!databaseUrl) throw new Error('Set RINIVO_BACKUP_DATABASE_URL or RINIVO_BACKUP_DATABASE_URL_FILE in the private environment.');
if (!encryptionKeyText) throw new Error('Set RINIVO_BACKUP_ENCRYPTION_KEY_FILE in the private environment.');
const key = Buffer.from(encryptionKeyText, 'base64');
if (key.length !== 32) throw new Error('RINIVO_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes.');
assertSupabaseProjectRef(databaseUrl, projectRef);

const backupDir = path.resolve(process.env.RINIVO_BACKUP_DIR || path.join(root, 'backups'));
await mkdir(backupDir, { recursive: true, mode: 0o700 });
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupPath = path.join(backupDir, `rinivo-${projectRef}-${timestamp}.rbackup`);
const pgDump = spawn(process.env.PG_DUMP_BIN || 'pg_dump', [
  '--format=custom', '--data-only', '--schema=public', '--no-owner', '--no-acl', '--file=-',
], { env: connectionEnvironment(databaseUrl), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
pgDump.stderr.on('data', () => {});
const closed = new Promise((resolve) => {
  pgDump.once('error', (error) => resolve({ error }));
  pgDump.once('close', (code) => resolve({ code }));
});

try {
  await encryptStreamToBackup(pgDump.stdout, backupPath, projectRef, key);
  const result = await closed;
  if (result.error || result.code !== 0) throw new Error('pg_dump failed; the encrypted backup was discarded.');
  const backupStat = await stat(backupPath);
  process.stdout.write(`Encrypted Rinivo backup created: ${backupPath} (${backupStat.size} bytes).\n`);
} catch {
  pgDump.kill();
  await closed;
  const { rm } = await import('node:fs/promises');
  await rm(backupPath, { force: true });
  process.stderr.write('Encrypted backup failed. No database contents were written to the logs.\n');
  process.exitCode = 1;
}
