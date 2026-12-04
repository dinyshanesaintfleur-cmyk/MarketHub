import 'dotenv/config';
import { spawn } from 'node:child_process';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';

const databaseUrl = process.env.MARKETHUB_RUNTIME_DATABASE_URL || process.env.DATABASE_URL || '';
if (databaseUrl && process.env.MARKETHUB_SUPABASE_PROJECT_REF) {
  try {
    assertSupabaseProjectRef(databaseUrl, process.env.MARKETHUB_SUPABASE_PROJECT_REF);
  } catch (error) {
    process.stderr.write(`${error.message}\nMarkethub development was not started.\n`);
    process.exit(1);
  }
}

const node = process.execPath;
const env = { ...process.env, DATABASE_URL: databaseUrl, NODE_ENV: 'development' };
const children = [];
let shuttingDown = false;

function stop(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 250).unref();
}

function start(args) {
  const child = spawn(node, args, { env, stdio: 'inherit' });
  children.push(child);
  child.on('error', (error) => {
    process.stderr.write(`Markethub development process failed: ${error.message}\n`);
    stop(1);
  });
  child.on('exit', (code) => {
    if (!shuttingDown && code !== 0) stop(code ?? 1);
  });
  return child;
}

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));

const api = start(['server/index.js']);
const expectedDatabase = databaseUrl ? 'postgres' : 'sqlite';
let ready = false;
let wrongDatabase = '';
for (let attempt = 0; attempt < 50 && !ready && !shuttingDown; attempt += 1) {
  try {
    const response = await fetch('http://127.0.0.1:4174/api/health');
    const health = await response.json();
    ready = response.ok && health.database === expectedDatabase;
    if (response.ok && health.database !== expectedDatabase) {
      wrongDatabase = health.database || 'unknown';
      break;
    }
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

if (!ready || api.exitCode !== null) {
  if (wrongDatabase) {
    process.stderr.write(`Port 4174 is already serving database=${wrongDatabase}; this project expects database=${expectedDatabase}. Stop the other Markethub server and retry.\n`);
  }
  process.stderr.write('Markethub API did not become ready; the web server was not started.\n');
  stop(1);
} else if (!shuttingDown) {
  start(['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4175', '--strictPort']);
}
