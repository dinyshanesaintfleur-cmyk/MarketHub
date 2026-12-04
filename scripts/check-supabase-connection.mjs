import { Pool } from 'pg';
import { readFileSync } from 'node:fs';

const connectionString = process.env.MARKETHUB_DATABASE_URL;
const supabaseCa = readFileSync(new URL('../certs/supabase-prod-ca-2021.crt', import.meta.url), 'utf8');
if (!connectionString) {
  console.error('URI de connexion absente.');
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
  console.log('Connexion PostgreSQL MarketHub vérifiée.');
} catch (error) {
  console.error(`Échec de connexion PostgreSQL (${error.code || 'erreur réseau'}).`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
