import { Pool } from 'pg';
import { readFileSync } from 'node:fs';
import { assertSupabaseProjectRef } from '../server/supabase-project-ref.js';

const connectionString = process.env.RINIVO_DATABASE_URL;
const projectRef = process.env.RINIVO_SUPABASE_PROJECT_REF;
const supabaseCa = readFileSync(new URL('../certs/supabase-prod-ca-2021.crt', import.meta.url), 'utf8');
if (!connectionString) {
  console.error('URI de connexion absente.');
  process.exit(1);
}
if (!/^[a-z0-9]{20}$/.test(projectRef || '')) {
  console.error('Référence Supabase invalide ou absente.');
  process.exit(1);
}
try {
  assertSupabaseProjectRef(connectionString, projectRef);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const pool = new Pool({
  connectionString,
  ssl: { ca: supabaseCa, rejectUnauthorized: true },
  max: 1,
  connectionTimeoutMillis: 10000,
});

try {
  await pool.query('SELECT 1');
  console.log('Connexion PostgreSQL Rinivo vérifiée.');
} catch (error) {
  console.error(`Échec de connexion PostgreSQL (${error.code || 'erreur réseau'}).`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
