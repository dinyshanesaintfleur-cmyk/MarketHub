import { Pool } from "jsr:@db/postgres@0.19.5";

function normalizeRow(row: Record<string, unknown> | undefined) {
  if (!row) return row;
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "bigint") {
      const numericValue = Number(value);
      row[key] = Number.isSafeInteger(numericValue)
        ? numericValue
        : value.toString();
      continue;
    }
    if (
      (key === "n" || key.endsWith("_count")) && typeof value === "string" &&
      /^\d+$/.test(value)
    ) {
      row[key] = Number(value);
    }
  }
  return row;
}

function postgresQuery(sql: string) {
  const ignoreDuplicates = /^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(sql);
  let parameterIndex = 0;
  let query = sql.trim()
    .replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, "INSERT INTO")
    .replace(/\bCOLLATE\s+NOCASE\b/gi, "")
    .replace(/\bLIKE\b/gi, "ILIKE")
    .replace(/\?/g, () => "$" + (++parameterIndex));
  if (ignoreDuplicates) query += " ON CONFLICT DO NOTHING";
  return query;
}

export async function createPostgresDatabase(
  connectionString: string,
  poolMax = 2,
) {
  const pool = new Pool(
    connectionString,
    Math.max(1, Math.min(4, Number(poolMax) || 2)),
    true,
  );
  const ping = await pool.connect();
  try {
    await ping.queryObject`SELECT 1`;
  } finally {
    ping.release();
  }

  async function execute(query: string, params: unknown[] = []) {
    const connection = await pool.connect();
    try {
      const result = await connection.queryObject(query, params);
      return {
        rows: result.rows as Record<string, unknown>[],
        rowCount: result.rowCount ?? result.rows.length,
      };
    } finally {
      connection.release();
    }
  }

  return {
    prepare(sql: string) {
      const query = postgresQuery(sql);
      return {
        get: async (...params: unknown[]) =>
          normalizeRow((await execute(query, params)).rows[0]) as
            | Record<string, any>
            | undefined,
        all: async (...params: unknown[]) =>
          (await execute(query, params)).rows.map((row) =>
            normalizeRow(row) as Record<string, any>
          ),
        run: async (...params: unknown[]) => {
          const result = await execute(query, params);
          return { rowCount: result.rowCount, changes: result.rowCount };
        },
      };
    },
    close: async () => {
      await pool.end();
    },
  };
}
