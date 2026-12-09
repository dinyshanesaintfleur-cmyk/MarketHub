import 'dotenv/config';
import { spawn } from 'node:child_process';
import { assertSupabaseProjectRef } from './supabase-project-ref.mjs';

const databaseUrl = process.env.RINIVO_RUNTIME_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) {
  process.stderr.write('DATABASE_URL is missing. Configure it in the local .env file first.\n');
  process.exit(1);
}

const expectedProjectRef = process.env.RINIVO_SUPABASE_PROJECT_REF;
if (!/^[a-z0-9]{20}$/.test(expectedProjectRef || '')) {
  process.stderr.write('RINIVO_SUPABASE_PROJECT_REF must be set to the 20-character project reference from Supabase.\n');
  process.exit(1);
}
try {
  const projectRef = assertSupabaseProjectRef(databaseUrl, expectedProjectRef);
  process.stdout.write(`Using the configured Rinivo Supabase project (${projectRef}).\n`);
} catch (error) {
  process.stderr.write(`${error.message}\nSupabase preview was not started. Check DATABASE_URL and RINIVO_SUPABASE_PROJECT_REF.\n`);
  process.exit(1);
}

const node = process.execPath;
const apiPort = Number(process.env.RINIVO_API_PORT || 4176);
const webPort = Number(process.env.RINIVO_WEB_PORT || 4177);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const appOrigins = new Set((process.env.APP_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean));
appOrigins.add(`http://127.0.0.1:${webPort}`);
appOrigins.add(`http://localhost:${webPort}`);
const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 300).unref();
}

function start(args, env) {
  const child = spawn(node, args, { env, stdio: 'inherit' });
  children.push(child);
  child.on('error', (error) => {
    process.stderr.write(`Rinivo Supabase development process failed: ${error.message}\n`);
    stop(1);
  });
  child.on('exit', (code) => {
    if (!stopping && code !== 0) stop(code ?? 1);
  });
  return child;
}

process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));

const apiEnv = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: String(apiPort),
  APP_ORIGINS: [...appOrigins].join(','),
};
const api = start(['server/index.js'], apiEnv);
let ready = false;
for (let attempt = 0; attempt < 100 && !ready && !stopping; attempt += 1) {
  if (api.exitCode !== null) break;
  try {
    const response = await fetch(`${apiUrl}/api/health`, { signal: AbortSignal.timeout(1500) });
    const body = await response.json();
    if (response.ok && body.database === 'postgres') ready = true;
    else if (response.ok) {
      process.stderr.write(`Rinivo API answered with database=${body.database}; refusing to start the Supabase web preview.\n`);
      break;
    }
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

if (!ready || api.exitCode !== null) {
  process.stderr.write('Supabase API did not become ready; the web server was not started.\n');
  stop(1);
} else if (!stopping) {
  const webEnv = { ...process.env, RINIVO_API_PROXY_TARGET: apiUrl };
  start(['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], webEnv);
}
