import { Pool } from 'pg';
import { readFileSync } from 'node:fs';

const supabaseCa = readFileSync(new URL('../certs/supabase-prod-ca-2021.crt', import.meta.url), 'utf8');

function normalizeRow(row) {
  if (!row) return row;
  for (const [key, value] of Object.entries(row)) {
    if ((key === 'n' || key.endsWith('_count')) && typeof value === 'string' && /^\d+$/.test(value)) {
      row[key] = Number(value);
    }
  }
  return row;
}

function postgresQuery(sql) {
  const ignoreDuplicates = /^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(sql);
  let parameterIndex = 0;
  let query = sql.trim()
    .replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO')
    .replace(/\bCOLLATE\s+NOCASE\b/gi, '')
    .replace(/\bLIKE\b/gi, 'ILIKE')
    .replace(/\?/g, () => '$' + (++parameterIndex));
  if (ignoreDuplicates) query += ' ON CONFLICT DO NOTHING';
  return query;
}

export async function createPostgresDatabase(connectionString, poolMax = 10) {
  const pool = new Pool({
    connectionString,
    ssl: { ca: supabaseCa, rejectUnauthorized: true },
    max: Math.max(1, Math.min(30, Number(poolMax) || 10)),
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
  });
  pool.on('error', (error) => {
    const code = typeof error?.code === 'string' ? error.code : 'unknown';
    process.stderr.write(`Markethub discarded an idle PostgreSQL connection after a transport error (${code}).\n`);
  });

  try {
    await pool.query('SELECT 1');
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    prepare(sql) {
      const query = postgresQuery(sql);
      return {
        get: async (...params) => normalizeRow((await pool.query(query, params)).rows[0]),
        all: async (...params) => (await pool.query(query, params)).rows.map(normalizeRow),
        run: async (...params) => pool.query(query, params),
      };
    },
    close: () => pool.end(),
  };
}
