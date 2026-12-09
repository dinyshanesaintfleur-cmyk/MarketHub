export function supabaseProjectRefFromUrl(connectionString) {
  if (!connectionString) return null;

  try {
    const url = new URL(connectionString);
    const directHost = url.hostname.match(/^db\.([a-z0-9]+)\.supabase\.co$/i);
    if (directHost) return directHost[1].toLowerCase();

    const username = decodeURIComponent(url.username);
    const poolerUser = username.match(/^[a-z0-9_]+\.([a-z0-9]+)$/i);
    return poolerUser?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function assertSupabaseProjectRef(connectionString, expectedRef) {
  const actualRef = supabaseProjectRefFromUrl(connectionString);
  if (!actualRef) {
    throw new Error("Cannot identify the Supabase project from DATABASE_URL.");
  }
  if (actualRef !== expectedRef.toLowerCase()) {
    throw new Error(
      `DATABASE_URL points to Supabase project ${actualRef}; expected ${expectedRef}.`,
    );
  }
  return actualRef;
}
