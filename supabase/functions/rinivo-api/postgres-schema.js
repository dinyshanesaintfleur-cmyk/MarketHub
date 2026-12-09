export const REQUIRED_POSTGRES_TABLES = Object.freeze([
  "users",
  "sessions",
  "password_reset_tokens",
  "products",
  "follows",
  "conversations",
  "messages",
  "posts",
  "post_likes",
  "post_comments",
  "stories",
]);

export async function assertPostgresSchema(db) {
  const tables = await db.prepare(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = ANY(?::text[])
  `).all([...REQUIRED_POSTGRES_TABLES]);
  const present = new Set(tables.map((row) => row.table_name));
  const missing = REQUIRED_POSTGRES_TABLES.filter((table) =>
    !present.has(table)
  );
  if (missing.length) {
    throw new Error(
      `Supabase schema is incomplete; missing required tables: ${
        missing.join(", ")
      }.`,
    );
  }
  const presenceColumn = await db.prepare(`
    SELECT 1 AS present FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'last_seen_at'
  `).get();
  if (!presenceColumn) {
    throw new Error(
      "Supabase schema is missing public.users.last_seen_at; apply the Rinivo user presence migration.",
    );
  }
  return true;
}

export async function assertPostgresRuntimeRole(db) {
  const role = await db.prepare(`
    SELECT r.rolsuper AS is_superuser,
      r.rolbypassrls AS bypasses_rls,
      r.rolcreaterole AS can_create_roles
    FROM pg_roles r WHERE r.rolname = current_user
  `).get();
  if (!role) throw new Error("Could not verify the PostgreSQL runtime role.");
  if (role.is_superuser || role.bypasses_rls || role.can_create_roles) {
    throw new Error(
      "The PostgreSQL runtime role is too privileged for production; use a dedicated restricted credential.",
    );
  }
  return true;
}
